import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  Lock,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  User,
  Wand2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";

const LIST_WIDTH_KEY = "ga:crm-inbox-list-width";
const DEFAULT_LIST_WIDTH = 220;
const MIN_LIST_WIDTH = 160;
const MAX_LIST_WIDTH = 360;

const INSPECTOR_WIDTH_KEY = "ga:crm-inbox-inspector-width";
const INSPECTOR_OPEN_KEY = "ga:crm-inbox-inspector-open";
const DEFAULT_INSPECTOR_WIDTH = 240;
const MIN_INSPECTOR_WIDTH = 180;
const MAX_INSPECTOR_WIDTH = 420;

function clampWidth(n: number, defaultWidth: number, minWidth: number, maxWidth: number): number {
  if (!Number.isFinite(n)) return defaultWidth;
  return Math.min(maxWidth, Math.max(minWidth, Math.round(n)));
}

function readStoredInspectorOpen(): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(INSPECTOR_OPEN_KEY) !== "false";
}

function usePersistedColumnWidth({
  storageKey,
  defaultWidth,
  minWidth,
  maxWidth,
  handleSide,
}: {
  storageKey: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  /** Which side of the panel hosts the drag handle ("right" for left column, "left" for right column). */
  handleSide: "left" | "right";
}) {
  const [width, setWidth] = useState<number>(() => {
    if (typeof window === "undefined") return defaultWidth;
    const raw = window.localStorage.getItem(storageKey);
    return raw ? clampWidth(Number(raw), defaultWidth, minWidth, maxWidth) : defaultWidth;
  });
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(defaultWidth);

  const updateWidth = useCallback(
    (next: number) => {
      const clamped = clampWidth(next, defaultWidth, minWidth, maxWidth);
      setWidth(clamped);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(storageKey, String(clamped));
      }
    },
    [storageKey, defaultWidth, minWidth, maxWidth],
  );

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e: PointerEvent) => {
      const delta =
        handleSide === "right"
          ? e.clientX - startXRef.current
          : startXRef.current - e.clientX;
      updateWidth(startWidthRef.current + delta);
    };
    const handleUp = () => setDragging(false);

    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    return () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
  }, [dragging, handleSide, updateWidth]);

  const startDrag = useCallback(
    (clientX: number) => {
      startXRef.current = clientX;
      startWidthRef.current = width;
      setDragging(true);
    },
    [width],
  );

  return {
    width,
    minWidth,
    maxWidth,
    dragging,
    updateWidth,
    resetWidth: useCallback(() => updateWidth(defaultWidth), [defaultWidth, updateWidth]),
    startDrag,
  };
}

function ColumnResizeHandle({
  ariaLabel,
  handleSide,
  column,
}: {
  ariaLabel: string;
  handleSide: "left" | "right";
  column: ReturnType<typeof usePersistedColumnWidth>;
}) {
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={ariaLabel}
      aria-valuemin={column.minWidth}
      aria-valuemax={column.maxWidth}
      aria-valuenow={column.width}
      title="Drag to resize · Double-click to reset"
      onPointerDown={(e) => {
        e.preventDefault();
        column.startDrag(e.clientX);
      }}
      onDoubleClick={column.resetWidth}
      onKeyDown={(e) => {
        const widenKey = handleSide === "right" ? "ArrowRight" : "ArrowLeft";
        const narrowKey = handleSide === "right" ? "ArrowLeft" : "ArrowRight";
        if (e.key === widenKey) {
          e.preventDefault();
          column.updateWidth(column.width + 24);
        } else if (e.key === narrowKey) {
          e.preventDefault();
          column.updateWidth(column.width - 24);
        }
      }}
      className={cn(
        "group hidden lg:block absolute inset-y-0 z-20 w-1.5 cursor-col-resize select-none focus-visible:outline-none",
        handleSide === "right" ? "right-0 translate-x-1/2" : "left-0 -translate-x-1/2",
      )}
    >
      <div
        className={cn(
          "mx-auto h-full w-px transition-colors group-hover:w-0.5 group-hover:bg-primary/60 group-focus-visible:w-0.5 group-focus-visible:bg-primary",
          column.dragging && "w-0.5 bg-primary",
        )}
      />
    </div>
  );
}

const WA_GATEWAY_URL = (
  import.meta.env.VITE_WA_GATEWAY_URL ?? "http://127.0.0.1:3215"
).replace(/\/$/, "");

type InboxFilter = "all" | "needs_human" | "ai" | "manual" | "resolved";
type ComposerMode = "reply" | "whisper";

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return "now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ts).toLocaleDateString();
}

function formatMessageTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type InboxCopilotCommand = {
  id: string;
  conversationId?: string;
  contactId?: string;
  search?: string;
  draftReply?: string;
};

export default function InboxTab({
  workspaceId,
  initialContactId,
  copilotCommand,
  onContextChange,
}: {
  workspaceId: Id<"workspaces">;
  initialContactId: Id<"crmContacts"> | null;
  copilotCommand?: InboxCopilotCommand | null;
  onContextChange?: (summary: string) => void;
}) {
  const conversations = useQuery(api.crm.listConversations, { workspaceId });
  const pipelines = useQuery(api.crm.listPipelines, { workspaceId });
  const channelsData = useQuery(api.channels.listWorkspaceChannels, { workspaceId });
  const membersData = useQuery(api.members.list, { workspaceId });

  const [selectedConversationId, setSelectedConversationId] =
    useState<Id<"crmConversations"> | null>(null);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [search, setSearch] = useState("");
  const [composerMode, setComposerMode] = useState<ComposerMode>("reply");
  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryText, setSummaryText] = useState<string | null>(null);

  const [notesDraft, setNotesDraft] = useState("");
  const [notesContactId, setNotesContactId] = useState<Id<"crmContacts"> | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [addingTask, setAddingTask] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastCopilotCmdIdRef = useRef<string | null>(null);
  const [copilotHighlightConvId, setCopilotHighlightConvId] = useState<string | null>(null);
  const [copilotDraftGlow, setCopilotDraftGlow] = useState(false);

  const [inspectorOpen, setInspectorOpen] = useState<boolean>(readStoredInspectorOpen);
  const listColumn = usePersistedColumnWidth({
    storageKey: LIST_WIDTH_KEY,
    defaultWidth: DEFAULT_LIST_WIDTH,
    minWidth: MIN_LIST_WIDTH,
    maxWidth: MAX_LIST_WIDTH,
    handleSide: "right",
  });
  const inspectorColumn = usePersistedColumnWidth({
    storageKey: INSPECTOR_WIDTH_KEY,
    defaultWidth: DEFAULT_INSPECTOR_WIDTH,
    minWidth: MIN_INSPECTOR_WIDTH,
    maxWidth: MAX_INSPECTOR_WIDTH,
    handleSide: "left",
  });

  const updateInspectorOpen = useCallback((next: boolean) => {
    setInspectorOpen(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(INSPECTOR_OPEN_KEY, String(next));
    }
  }, []);

  const markRead = useMutation(api.crm.markConversationRead);
  const seedDemoData = useMutation(api.crm.seedDemoData);
  const setMode = useMutation(api.crm.setConversationMode);
  const setStatus = useMutation(api.crm.setConversationStatus);
  const sendHumanReply = useMutation(api.crm.sendHumanReply);
  const setContactOptOut = useMutation(api.crm.setContactOptOut);
  const addWhisperNote = useMutation(api.crm.addWhisperNote);
  const moveContactStage = useMutation(api.crm.moveContactStage);
  const updateContact = useMutation(api.crm.updateContact);
  const createTask = useMutation(api.crm.createTask);
  const toggleTask = useMutation(api.crm.toggleTask);
  const deleteTask = useMutation(api.crm.deleteTask);

  const draftSuggestedReply = useAction(api.crm_ai.draftSuggestedReply);
  const summarizeThread = useAction(api.crm_ai.summarizeThread);

  const channelMap = useMemo(() => {
    const map = new Map<
      Id<"whatsappChannels">,
      NonNullable<typeof channelsData>["channels"][number]
    >();
    for (const ch of channelsData?.channels ?? []) {
      map.set(ch._id, ch);
    }
    return map;
  }, [channelsData]);

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of membersData?.members ?? []) {
      map.set(m.userId, m.name || m.email || "Team member");
    }
    return map;
  }, [membersData]);

  const initialMatchedConv = useMemo(() => {
    if (!initialContactId || !conversations) return null;
    return conversations.find((c) => c.contactId === initialContactId) ?? null;
  }, [initialContactId, conversations]);

  const effectiveConversationId =
    selectedConversationId ??
    initialMatchedConv?._id ??
    (!initialContactId ? (conversations?.[0]?._id ?? null) : null);

  // Mark initial contact conversation as read when navigated from Pipeline/Contacts.
  useEffect(() => {
    if (!selectedConversationId && initialMatchedConv && initialMatchedConv.unreadCount > 0) {
      void markRead({ conversationId: initialMatchedConv._id, workspaceId }).catch(() => {});
    }
  }, [selectedConversationId, initialMatchedConv, markRead, workspaceId]);

  const filteredConversations = useMemo(() => {
    const list = conversations ?? [];
    const term = search.trim().toLowerCase();
    return list.filter((conv) => {
      if (filter === "needs_human" && conv.status !== "needs_human") return false;
      if (filter === "ai" && !(conv.mode === "ai" && conv.status !== "closed")) return false;
      if (filter === "manual" && !(conv.mode === "manual" && conv.status !== "closed")) {
        return false;
      }
      if (filter === "resolved" && conv.status !== "closed") return false;

      if (!term) return true;
      const name = conv.contact?.name?.toLowerCase() ?? "";
      const phone = conv.contact?.phone?.toLowerCase() ?? "";
      const company = conv.contact?.company?.toLowerCase() ?? "";
      const preview = conv.lastMessagePreview?.toLowerCase() ?? "";
      return (
        name.includes(term) ||
        phone.includes(term) ||
        company.includes(term) ||
        preview.includes(term)
      );
    });
  }, [conversations, filter, search]);

  const needsHumanCount = useMemo(
    () => (conversations ?? []).filter((c) => c.status === "needs_human").length,
    [conversations],
  );

  const startContactConversation = useMutation(api.crm.startContactConversation);
  const [startingConversation, setStartingConversation] = useState(false);

  const activeThread = useQuery(
    api.crm.getConversation,
    effectiveConversationId
      ? { conversationId: effectiveConversationId, workspaceId }
      : "skip",
  );

  const initialContactData = useQuery(
    api.crm.getContact,
    initialContactId && !effectiveConversationId
      ? { contactId: initialContactId, workspaceId }
      : "skip",
  );

  const activeContact = activeThread?.contact ?? initialContactData?.contact ?? null;
  const activeConversation = activeThread?.conversation ?? null;

  const handleStartContactConversation = async () => {
    if (!initialContactId || startingConversation) return;
    setStartingConversation(true);
    try {
      const convId = await startContactConversation({
        contactId: initialContactId,
        workspaceId,
      });
      setSelectedConversationId(convId);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not start conversation"));
    } finally {
      setStartingConversation(false);
    }
  };

  const contactTasks = useQuery(
    api.crm.listTasks,
    activeContact ? { workspaceId, contactId: activeContact._id } : "skip",
  );

  // Sync notes draft when selected contact changes.
  const currentNotesContactId = activeContact?._id ?? null;
  if (currentNotesContactId !== notesContactId) {
    setNotesContactId(currentNotesContactId);
    setNotesDraft(activeContact?.notes ?? "");
  }

  // Scroll to bottom when messages update.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThread?.messages.length, effectiveConversationId]);

  useEffect(() => {
    if (!copilotCommand || lastCopilotCmdIdRef.current === copilotCommand.id) return;
    lastCopilotCmdIdRef.current = copilotCommand.id;

    if (copilotCommand.search !== undefined) {
      setSearch(copilotCommand.search);
    }

    let matchedConvId: Id<"crmConversations"> | undefined;
    if (copilotCommand.conversationId) {
      matchedConvId = copilotCommand.conversationId as Id<"crmConversations">;
    } else if (copilotCommand.contactId && conversations) {
      matchedConvId = conversations.find((c) => c.contactId === copilotCommand.contactId)?._id;
    }

    if (matchedConvId) {
      setFilter("all");
      setSelectedConversationId(matchedConvId);
      setCopilotHighlightConvId(matchedConvId);
    }

    if (copilotCommand.draftReply) {
      setComposerMode("reply");
      setDraftText(copilotCommand.draftReply);
      setCopilotDraftGlow(true);
      const t = window.setTimeout(() => setCopilotDraftGlow(false), 6000);
      return () => window.clearTimeout(t);
    }
  }, [copilotCommand, conversations]);

  useEffect(() => {
    if (!copilotHighlightConvId) return;
    const t = window.setTimeout(() => setCopilotHighlightConvId(null), 7000);
    return () => window.clearTimeout(t);
  }, [copilotHighlightConvId]);

  useEffect(() => {
    if (!onContextChange) return;
    if (!activeConversation || !activeContact) {
      onContextChange(
        `Active Screen: CRM Inbox (${conversations?.length ?? 0} conversations, filter=${filter}${search ? `, search="${search}"` : ""}). No conversation selected.`,
      );
      return;
    }
    const recentMsgs = (activeThread?.messages ?? [])
      .slice(-4)
      .map((m) => `${m.direction}: ${m.content.slice(0, 120)}`)
      .join(" | ");
    onContextChange(
      `Active Screen: CRM Inbox\nOpen Conversation ID: ${activeConversation._id} (status: ${activeConversation.status}, mode: ${activeConversation.mode})\nOpen Contact ID: ${activeContact._id} · Name: ${activeContact.name} · Phone: ${activeContact.phone ?? "none"} · Stage: ${activeContact.stageId}\nRecent Messages: ${recentMsgs || "none"}`,
    );
  }, [
    onContextChange,
    activeConversation,
    activeContact,
    activeThread?.messages,
    conversations?.length,
    filter,
    search,
  ]);

  const contactPipeline = useMemo(() => {
    if (!pipelines || !activeContact) return null;
    return (
      pipelines.find((p) => p._id === activeContact.pipelineId) ??
      pipelines.find((p) => p.isDefault) ??
      pipelines[0] ??
      null
    );
  }, [pipelines, activeContact]);

  const handleSelectConversation = (convId: Id<"crmConversations">, unreadCount: number) => {
    setSelectedConversationId(convId);
    setSummaryText(null);
    if (unreadCount > 0) {
      void markRead({ conversationId: convId, workspaceId }).catch(() => {});
    }
  };

  const handleToggleMode = async () => {
    if (!activeConversation) return;
    const nextMode = activeConversation.mode === "ai" ? "manual" : "ai";
    try {
      await setMode({
        conversationId: activeConversation._id,
        mode: nextMode,
        workspaceId,
      });
      toast.success(
        nextMode === "ai"
          ? "Switched to AI Auto-Reply"
          : "Switched to Manual human mode",
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update conversation mode"));
    }
  };

  const handleToggleStatus = async () => {
    if (!activeConversation) return;
    const nextStatus = activeConversation.status === "closed" ? "open" : "closed";
    try {
      await setStatus({
        conversationId: activeConversation._id,
        status: nextStatus,
        workspaceId,
      });
      toast.success(nextStatus === "closed" ? "Conversation resolved" : "Conversation reopened");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update conversation status"));
    }
  };

  const handleSummarize = async () => {
    if (!activeConversation) return;
    setSummarizing(true);
    try {
      const summary = await summarizeThread({
        conversationId: activeConversation._id,
      });
      setSummaryText(summary);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not summarize conversation"));
    } finally {
      setSummarizing(false);
    }
  };

  const handleAiDraft = async () => {
    if (!activeConversation) return;
    setDrafting(true);
    try {
      const suggestion = await draftSuggestedReply({
        conversationId: activeConversation._id,
      });
      setComposerMode("reply");
      setDraftText(suggestion);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not generate draft reply"));
    } finally {
      setDrafting(false);
    }
  };

  const handleSend = async () => {
    if (!activeConversation) return;
    const text = draftText.trim();
    if (!text) return;

    setSending(true);
    try {
      if (composerMode === "whisper") {
        await addWhisperNote({
          conversationId: activeConversation._id,
          content: text,
          workspaceId,
        });
        setDraftText("");
        toast.success("Internal whisper note added");
        return;
      }

      // Attempt WhatsApp Gateway delivery when a channel is linked.
      let gatewayNotice: string | null = null;
      let externalMessageId: string | undefined;
      let deliveryStatus: "sent" | "failed" | undefined;
      const linkedChannel = channelMap.get(activeConversation.channelId);
      const targetPhone =
        activeContact?.phone || activeConversation.externalJid || "";

      if (activeConversation.channelId && targetPhone) {
        const basePath =
          linkedChannel?.scope === "agent" && linkedChannel.agentId
            ? `/sessions/${linkedChannel.agentId}`
            : `/channels/${activeConversation.channelId}`;
        try {
          const res = await fetch(`${WA_GATEWAY_URL}${basePath}/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ phone: targetPhone, text }),
          });
          if (!res.ok) {
            const err = (await res.json().catch(() => ({}))) as { error?: string };
            gatewayNotice =
              err.error ||
              "WhatsApp Gateway returned an error — saved in CRM only.";
            deliveryStatus = "failed";
          } else {
            const data = (await res.json().catch(() => ({}))) as {
              messageId?: string | null;
            };
            if (typeof data.messageId === "string" && data.messageId) {
              externalMessageId = data.messageId;
            }
            deliveryStatus = "sent";
          }
        } catch {
          gatewayNotice =
            "WhatsApp Gateway is offline — reply saved in CRM, but not sent to WhatsApp.";
          deliveryStatus = "failed";
        }
      }

      await sendHumanReply({
        conversationId: activeConversation._id,
        content: text,
        workspaceId,
        ...(externalMessageId ? { externalMessageId } : {}),
        ...(deliveryStatus ? { deliveryStatus } : {}),
        ...(gatewayNotice ? { deliveryError: gatewayNotice } : {}),
      });
      setDraftText("");
      if (gatewayNotice) {
        toast.warning(gatewayNotice);
      } else {
        toast.success("Reply sent");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send message"));
    } finally {
      setSending(false);
    }
  };

  const handleStageChange = async (stageId: string) => {
    if (!activeContact) return;
    try {
      await moveContactStage({
        contactId: activeContact._id,
        stageId,
        pipelineId: activeContact.pipelineId,
        workspaceId,
      });
      toast.success("Pipeline stage updated");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update stage"));
    }
  };

  const handleSaveNotes = async () => {
    if (!activeContact) return;
    setSavingNotes(true);
    try {
      await updateContact({
        contactId: activeContact._id,
        workspaceId,
        notes: notesDraft,
      });
      toast.success("Notes saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save notes"));
    } finally {
      setSavingNotes(false);
    }
  };

  const handleAddTag = async () => {
    if (!activeContact) return;
    const tag = newTag.trim();
    if (!tag) return;
    try {
      await updateContact({
        contactId: activeContact._id,
        workspaceId,
        tags: [...activeContact.tags, tag],
      });
      setNewTag("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not add tag"));
    }
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    if (!activeContact) return;
    try {
      await updateContact({
        contactId: activeContact._id,
        workspaceId,
        tags: activeContact.tags.filter((t) => t !== tagToRemove),
      });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not remove tag"));
    }
  };

  const handleAddTask = async () => {
    if (!activeContact) return;
    const title = newTaskTitle.trim();
    if (!title) return;
    setAddingTask(true);
    try {
      await createTask({
        workspaceId,
        contactId: activeContact._id,
        title,
      });
      setNewTaskTitle("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not add task"));
    } finally {
      setAddingTask(false);
    }
  };

  const filterPills: Array<{ id: InboxFilter; label: string; count?: number }> = [
    { id: "all", label: "All" },
    {
      id: "needs_human",
      label: "Needs Human",
      count: needsHumanCount > 0 ? needsHumanCount : undefined,
    },
    { id: "ai", label: "AI Active" },
    { id: "manual", label: "Manual" },
    { id: "resolved", label: "Resolved" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* Left Pane: Conversation List (Resizable & Persisted) */}
      <div
        data-inbox-list
        style={{ "--list-width": `${listColumn.width}px` } as CSSProperties}
        className="relative flex w-full shrink-0 flex-col border-b lg:h-full lg:w-[var(--list-width)] lg:border-r lg:border-b-0"
      >
        <ColumnResizeHandle
          ariaLabel="Resize conversation list column"
          handleSide="right"
          column={listColumn}
        />
        <div className="space-y-2 border-b p-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats..."
              className="h-8 pl-8 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {filterPills.map((pill) => {
              const active = filter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilter(pill.id)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <span>{pill.label}</span>
                  {pill.count !== undefined && (
                    <span
                      className={`rounded-full px-1.5 text-[10px] ${
                        active
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {pill.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto divide-y">
          {conversations === undefined ? (
            <div className="flex items-center justify-center py-12">
              <Spinner className="size-5" />
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="space-y-3 px-4 py-10 text-center text-sm text-muted-foreground">
              <p>
                {conversations.length === 0
                  ? "No WhatsApp conversations yet. Inbound WhatsApp messages will appear here automatically."
                  : "No conversations match your current filter."}
              </p>
              {conversations.length === 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={seedingDemo}
                  className="cursor-pointer gap-1.5"
                  onClick={async () => {
                    setSeedingDemo(true);
                    try {
                      const res = await seedDemoData({ workspaceId });
                      if (res.seeded) {
                        toast.success("Demo Mode loaded across Inbox, Pipeline, Links, Forms & Broadcasts!");
                      } else {
                        toast.info(res.reason ?? "Demo data is already loaded.");
                      }
                    } catch (error) {
                      toast.error(getErrorMessage(error, "Could not load demo data"));
                    } finally {
                      setSeedingDemo(false);
                    }
                  }}
                >
                  {seedingDemo ? <Spinner className="size-3.5" /> : <Sparkles className="size-3.5 text-primary" />}
                  <span>Try with Demo Data</span>
                </Button>
              )}
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const selected = conv._id === effectiveConversationId;
              const ch = channelMap.get(conv.channelId);
              const ownerLabel =
                (conv.assignedTo ? memberNameMap.get(conv.assignedTo) : undefined) ??
                conv.assignedOperatorName ??
                conv.contact?.assignedOperatorName;
              return (
                <button
                  key={conv._id}
                  type="button"
                  onClick={() => handleSelectConversation(conv._id, conv.unreadCount)}
                  className={`flex w-full cursor-pointer flex-col gap-1.5 px-3 py-3 text-left transition-colors ${
                    copilotHighlightConvId === conv._id
                      ? "bg-primary/10 ring-2 ring-inset ring-primary/60"
                      : selected
                        ? "bg-accent/70"
                        : "hover:bg-accent/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">
                      {conv.contact?.name ?? conv.externalJid}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {conv.unreadCount > 0 && (
                        <Badge className="h-5 min-w-5 justify-center rounded-full px-1.5 text-[10px]">
                          {conv.unreadCount}
                        </Badge>
                      )}
                      <span className="text-[11px] text-muted-foreground">
                        {formatRelativeTime(conv.lastMessageAt)}
                      </span>
                    </div>
                  </div>

                  <p className="line-clamp-1 text-xs text-muted-foreground">
                    {conv.lastMessagePreview || "No messages yet"}
                  </p>

                  <div className="flex flex-wrap items-center gap-1">
                    {(conv.isDemo || conv.contact?.isDemo) && (
                      <Badge
                        variant="outline"
                        className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                      >
                        Demo
                      </Badge>
                    )}
                    {conv.status === "needs_human" && (
                      <Badge
                        variant="outline"
                        className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                      >
                        Needs Human
                      </Badge>
                    )}
                    {conv.status === "closed" && (
                      <Badge variant="secondary" className="text-[10px]">
                        Resolved
                      </Badge>
                    )}
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${
                        conv.mode === "ai"
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                      }`}
                    >
                      {conv.mode === "ai" ? "AI" : "Manual"}
                    </Badge>
                    {ch && (
                      <Badge variant="outline" className="max-w-[130px] truncate text-[10px]">
                        {ch.label}
                      </Badge>
                    )}
                    {ownerLabel && (
                      <Badge variant="secondary" className="max-w-[120px] gap-1 truncate text-[10px]">
                        <User className="size-2.5 shrink-0" />
                        <span className="truncate">{ownerLabel}</span>
                      </Badge>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Center Pane: Message Thread & Composer */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted/20">
        {!effectiveConversationId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
            <MessageSquare className="size-8 opacity-40" />
            <p className="text-sm font-medium text-foreground">
              {initialContactId && !initialMatchedConv
                ? initialContactData?.contact?.name
                  ? `No WhatsApp thread with ${initialContactData.contact.name} yet`
                  : "No WhatsApp conversation for this contact yet"
                : "Select a conversation"}
            </p>
            <p className="max-w-sm text-xs">
              {initialContactId && !initialMatchedConv
                ? "Their details are loaded in the Contact Info panel on the right. Start a conversation now to send the first WhatsApp message or add an internal note."
                : "Choose a WhatsApp thread on the left to view messages, collaborate with internal whispers, or take over from AI."}
            </p>
            {initialContactId && !initialMatchedConv ? (
              <Button
                type="button"
                size="sm"
                disabled={startingConversation}
                onClick={() => void handleStartContactConversation()}
                className="mt-1 cursor-pointer gap-1.5"
              >
                {startingConversation ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <MessageSquare className="size-3.5" />
                )}
                Start Conversation / Add Note
              </Button>
            ) : (
              (conversations?.length ?? 0) === 0 && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  <Button asChild type="button" size="sm" variant="default">
                    <Link to={`/w/${workspaceId}/omni-growth?tab=forms`}>
                      Create Lead Form
                    </Link>
                  </Button>
                  <Button asChild type="button" size="sm" variant="outline">
                    <Link to={`/w/${workspaceId}/settings`}>
                      Connect WhatsApp
                    </Link>
                  </Button>
                </div>
              )
            )}
          </div>
        ) : activeThread === undefined ? (
          <div className="flex flex-1 items-center justify-center">
            <Spinner className="size-6" />
          </div>
        ) : (
          <>
            {/* Top Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-background px-4 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-sm font-semibold">
                    {activeContact?.name ?? activeConversation?.externalJid}
                  </h2>
                  {activeContact?.phone && (
                    <span className="text-xs text-muted-foreground">
                      +{activeContact.phone}
                    </span>
                  )}
                  {activeContact?.optedOut && (
                    <Badge
                      variant="outline"
                      className="gap-1 border-red-500/40 bg-red-500/10 text-[10px] text-red-600 dark:text-red-400"
                      title={activeContact.optOutReason ?? "Contact opted out"}
                    >
                      <Ban className="size-2.5" />
                      Opted Out
                    </Badge>
                  )}
                </div>
                {activeConversation?.status === "needs_human" &&
                  activeConversation.escalationReason && (
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      <span className="truncate">{activeConversation.escalationReason}</span>
                    </div>
                  )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeContact && (
                  <Button
                    type="button"
                    size="sm"
                    variant={activeContact.optedOut ? "destructive" : "outline"}
                    onClick={async () => {
                      try {
                        await setContactOptOut({
                          contactId: activeContact._id,
                          optedOut: !activeContact.optedOut,
                          workspaceId,
                        });
                        toast.success(
                          activeContact.optedOut
                            ? "Contact opted back in"
                            : "Contact marked as opted out",
                        );
                      } catch (err) {
                        toast.error(getErrorMessage(err, "Could not update opt-out status"));
                      }
                    }}
                    className="cursor-pointer gap-1.5"
                    title={
                      activeContact.optedOut
                        ? "Opted out — click to opt back in"
                        : "Mark contact as opted out of broadcasts & AI replies"
                    }
                  >
                    <Ban className="size-3.5" />
                    <span>{activeContact.optedOut ? "Opt Back In" : "Opt Out"}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant={activeConversation?.mode === "ai" ? "default" : "outline"}
                  onClick={() => void handleToggleMode()}
                  className="cursor-pointer gap-1.5"
                >
                  {activeConversation?.mode === "ai" ? (
                    <>
                      <Bot className="size-3.5" />
                      <span>AI Auto-Reply</span>
                    </>
                  ) : (
                    <>
                      <User className="size-3.5" />
                      <span>Manual</span>
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleToggleStatus()}
                  className="cursor-pointer gap-1.5"
                >
                  {activeConversation?.status === "closed" ? (
                    <>
                      <RotateCcw className="size-3.5" />
                      <span>Reopen</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="size-3.5" />
                      <span>Resolve</span>
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={summarizing}
                  onClick={() => void handleSummarize()}
                  className="cursor-pointer gap-1.5"
                >
                  {summarizing ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )}
                  <span>AI Summarize</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={drafting}
                  onClick={() => void handleAiDraft()}
                  className="cursor-pointer gap-1.5"
                >
                  {drafting ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <Wand2 className="size-3.5" />
                  )}
                  <span>AI Draft</span>
                </Button>

                {!inspectorOpen && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => updateInspectorOpen(true)}
                    title="Show contact details"
                    aria-label="Show contact details"
                    className="cursor-pointer gap-1.5"
                  >
                    <PanelRightOpen className="size-3.5" />
                    <span className="hidden sm:inline">Contact</span>
                  </Button>
                )}
              </div>
            </div>

            {/* AI Summary Card */}
            {summaryText && (
              <div className="mx-4 mt-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs">
                <div className="mb-1 flex items-center justify-between gap-2 font-medium text-primary">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="size-3.5" />
                    AI Thread Summary
                  </span>
                  <button
                    type="button"
                    onClick={() => setSummaryText(null)}
                    aria-label="Dismiss summary"
                    className="cursor-pointer text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
                <p className="whitespace-pre-wrap text-foreground/90">{summaryText}</p>
              </div>
            )}

            {/* Message Thread */}
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {activeThread.messages.length === 0 ? (
                <div className="py-12 text-center text-xs text-muted-foreground">
                  No messages in this thread yet.
                </div>
              ) : (
                activeThread.messages.map((msg) => {
                  if (msg.direction === "whisper") {
                    return (
                      <div
                        key={msg._id}
                        className="mx-auto max-w-xl rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-sm"
                      >
                        <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          <span className="flex items-center gap-1.5">
                            <Lock className="size-3" />
                            Internal Note — Not sent to customer
                          </span>
                          <span>
                            {msg.senderName ?? "Teammate"} · {formatMessageTime(msg.createdAt)}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap text-foreground">{msg.content}</p>
                      </div>
                    );
                  }

                  const isInbound = msg.direction === "inbound";
                  const isAi = msg.direction === "outbound_ai";

                  return (
                    <div
                      key={msg._id}
                      className={`flex flex-col ${isInbound ? "items-start" : "items-end"}`}
                    >
                      <div
                        className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm shadow-xs ${
                          isInbound
                            ? "rounded-tl-xs border bg-background text-foreground"
                            : isAi
                              ? "rounded-tr-xs border border-emerald-500/30 bg-emerald-500/10 text-foreground"
                              : "rounded-tr-xs bg-primary text-primary-foreground"
                        }`}
                      >
                        <div
                          className={`mb-1 flex items-center gap-1.5 text-[11px] ${
                            isInbound || isAi
                              ? "text-muted-foreground"
                              : "text-primary-foreground/80"
                          }`}
                        >
                          {isAi && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <Bot className="size-2.5" />
                              AI
                            </span>
                          )}
                          <span className="font-medium">
                            {isInbound
                              ? msg.senderName ?? activeContact?.name ?? "Customer"
                              : msg.senderName ?? (isAi ? "AI Agent" : "Teammate")}
                          </span>
                          <span>·</span>
                          <span>{formatMessageTime(msg.createdAt)}</span>
                          {!isInbound && msg.deliveryStatus && (
                            <span
                              className="inline-flex items-center gap-0.5"
                              title={
                                msg.deliveryStatus === "failed"
                                  ? msg.deliveryError ?? "Delivery failed"
                                  : `Status: ${msg.deliveryStatus}`
                              }
                            >
                              {msg.deliveryStatus === "failed" ? (
                                <AlertCircle className="size-3 text-red-400" />
                              ) : msg.deliveryStatus === "read" ? (
                                <CheckCheck className="size-3 text-sky-400" />
                              ) : msg.deliveryStatus === "delivered" ? (
                                <CheckCheck className="size-3 opacity-80" />
                              ) : (
                                <Check className="size-3 opacity-70" />
                              )}
                            </span>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <div className="border-t bg-background p-3">
              <div className="mb-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setComposerMode("reply")}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    composerMode === "reply"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Send className="size-3" />
                  <span>Reply (WhatsApp)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setComposerMode("whisper")}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    composerMode === "whisper"
                      ? "bg-amber-500 text-white"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Lock className="size-3" />
                  <span>Internal Whisper</span>
                </button>
              </div>

              <div className="flex items-end gap-2">
                <Textarea
                  rows={2}
                  value={draftText}
                  onChange={(e) => {
                    setDraftText(e.target.value);
                    if (copilotDraftGlow) setCopilotDraftGlow(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={
                    composerMode === "whisper"
                      ? "Write an internal note for your team (never sent to customer)..."
                      : "Type a WhatsApp reply... (Enter to send, Shift+Enter for new line)"
                  }
                  className={
                    composerMode === "whisper"
                      ? "min-h-[60px] border-amber-500/50 bg-amber-500/5 focus-visible:ring-amber-500/40"
                      : copilotDraftGlow
                        ? "min-h-[60px] ring-2 ring-primary/60"
                        : "min-h-[60px]"
                  }
                />
                <Button
                  type="button"
                  disabled={sending || !draftText.trim()}
                  onClick={() => void handleSend()}
                  className={`cursor-pointer gap-1.5 ${
                    composerMode === "whisper"
                      ? "bg-amber-600 text-white hover:bg-amber-700"
                      : ""
                  }`}
                >
                  {sending ? (
                    <Spinner className="size-4" />
                  ) : composerMode === "whisper" ? (
                    <Lock className="size-4" />
                  ) : (
                    <Send className="size-4" />
                  )}
                  <span>{composerMode === "whisper" ? "Add Note" : "Send"}</span>
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Right Pane: Contact Info & Tasks (Resizable & Collapsible) */}
      {inspectorOpen && (
        <div
          data-inbox-inspector
          style={{ "--inspector-width": `${inspectorColumn.width}px` } as CSSProperties}
          className="relative flex w-full shrink-0 flex-col overflow-y-auto border-t bg-background p-3.5 lg:h-full lg:w-[var(--inspector-width)] lg:border-t-0 lg:border-l"
        >
          <ColumnResizeHandle
            ariaLabel="Resize contact details column"
            handleSide="left"
            column={inspectorColumn}
          />

          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              Contact Info
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => updateInspectorOpen(false)}
              title="Collapse contact details"
              aria-label="Collapse contact details"
              className="size-6 cursor-pointer text-muted-foreground hover:text-foreground"
            >
              <PanelRightClose className="size-3.5" />
            </Button>
          </div>

          {!activeContact ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              Select a conversation to view contact details and follow-up tasks.
            </div>
          ) : (
            <div className="space-y-5">
            {/* Contact Header */}
            <div className="space-y-1">
              <h3 className="text-sm font-semibold">{activeContact.name}</h3>
              {activeContact.company && (
                <p className="text-xs text-muted-foreground">{activeContact.company}</p>
              )}
              {activeContact.phone && (
                <p className="text-xs text-muted-foreground">+{activeContact.phone}</p>
              )}
              {activeContact.email && (
                <p className="text-xs text-muted-foreground">{activeContact.email}</p>
              )}
            </div>

            {/* Pipeline Stage */}
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Pipeline Stage</Label>
              <Select
                value={activeContact.stageId}
                onValueChange={(value) => void handleStageChange(value)}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Select stage" />
                </SelectTrigger>
                <SelectContent>
                  {(contactPipeline?.stages ?? [])
                    .slice()
                    .sort((a, b) => a.order - b.order)
                    .map((stage) => (
                      <SelectItem key={stage.id} value={stage.id}>
                        <span className="flex items-center gap-2">
                          <span
                            className="inline-block size-2 rounded-full"
                            style={{ backgroundColor: stage.color }}
                          />
                          <span>{stage.name}</span>
                        </span>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {/* Lead Owner */}
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Lead Owner</Label>
              <Select
                value={activeContact.assignedTo ?? "unassigned"}
                onValueChange={(val) => {
                  if (val === "unassigned") {
                    void updateContact({
                      contactId: activeContact._id,
                      workspaceId,
                      clearAssignedTo: true,
                    });
                  } else {
                    void updateContact({
                      contactId: activeContact._id,
                      workspaceId,
                      assignedTo: val as Id<"users">,
                    });
                  }
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Select owner" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unassigned">
                    {activeContact.assignedOperatorName
                      ? `${activeContact.assignedOperatorName} (Rotator)`
                      : "Unassigned"}
                  </SelectItem>
                  {(membersData?.members ?? []).map((m) => (
                    <SelectItem key={m.userId} value={m.userId}>
                      {m.name || m.email || "Team member"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Attribution & Custom Form Fields */}
            {(activeContact.utmSource ||
              activeContact.utmMedium ||
              activeContact.utmCampaign ||
              (activeContact.customFields &&
                Object.keys(activeContact.customFields).length > 0)) && (
              <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5">
                {(activeContact.utmSource ||
                  activeContact.utmMedium ||
                  activeContact.utmCampaign) && (
                  <div className="flex flex-wrap gap-1">
                    {activeContact.utmSource && (
                      <Badge variant="outline" className="text-[10px]">
                        src: {activeContact.utmSource}
                      </Badge>
                    )}
                    {activeContact.utmMedium && (
                      <Badge variant="outline" className="text-[10px]">
                        med: {activeContact.utmMedium}
                      </Badge>
                    )}
                    {activeContact.utmCampaign && (
                      <Badge variant="outline" className="text-[10px]">
                        camp: {activeContact.utmCampaign}
                      </Badge>
                    )}
                  </div>
                )}
                {activeContact.customFields &&
                  Object.keys(activeContact.customFields).length > 0 && (
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">
                        Form / Custom Fields
                      </Label>
                      <dl className="space-y-1 text-xs">
                        {Object.entries(activeContact.customFields).map(([k, v]) => (
                          <div key={k} className="flex items-baseline justify-between gap-2">
                            <dt className="shrink-0 text-muted-foreground">{k}:</dt>
                            <dd className="truncate text-right font-medium text-foreground" title={v}>
                              {v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
              </div>
            )}

            {/* Tags */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Tags</Label>
              <div className="flex flex-wrap gap-1.5">
                {activeContact.tags.length === 0 ? (
                  <span className="text-xs text-muted-foreground">No tags yet</span>
                ) : (
                  activeContact.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="gap-1 pr-1 text-[11px]">
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => void handleRemoveTag(tag)}
                        aria-label={`Remove tag ${tag}`}
                        className="cursor-pointer rounded-full p-0.5 hover:bg-foreground/10"
                      >
                        <X className="size-2.5" />
                      </button>
                    </Badge>
                  ))
                )}
              </div>
              <div className="flex gap-1.5">
                <Input
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleAddTag();
                    }
                  }}
                  placeholder="Add tag..."
                  className="h-7 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleAddTag()}
                  disabled={!newTag.trim()}
                  className="h-7 cursor-pointer px-2 text-xs"
                >
                  Add
                </Button>
              </div>
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Notes</Label>
              <Textarea
                rows={3}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Context, preferences, deal notes..."
                className="text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingNotes}
                onClick={() => void handleSaveNotes()}
                className="h-7 cursor-pointer text-xs"
              >
                {savingNotes ? "Saving..." : "Save Notes"}
              </Button>
            </div>

            {/* Follow-up Tasks */}
            <div className="space-y-2 border-t pt-4">
              <Label className="text-xs text-muted-foreground">Follow-up Tasks</Label>
              <div className="flex gap-1.5">
                <Input
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleAddTask();
                    }
                  }}
                  placeholder="Add follow-up task..."
                  className="h-8 text-xs"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  disabled={addingTask || !newTaskTitle.trim()}
                  onClick={() => void handleAddTask()}
                  aria-label="Add task"
                  className="size-8 shrink-0 cursor-pointer"
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>

              <div className="space-y-1.5">
                {contactTasks === undefined ? (
                  <div className="py-2">
                    <Spinner className="size-4" />
                  </div>
                ) : contactTasks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No follow-up tasks.</p>
                ) : (
                  contactTasks.map((task) => (
                    <div
                      key={task._id}
                      className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs"
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                        <Checkbox
                          checked={task.completed}
                          onCheckedChange={(checked) =>
                            void toggleTask({
                              taskId: task._id,
                              completed: Boolean(checked),
                              workspaceId,
                            })
                          }
                        />
                        <span
                          className={`truncate ${
                            task.completed ? "text-muted-foreground line-through" : ""
                          }`}
                        >
                          {task.title}
                        </span>
                      </label>
                      <ConfirmDeleteButton
                        itemType="task"
                        itemName={task.title}
                        size="icon"
                        className="size-6 shrink-0 cursor-pointer text-muted-foreground hover:text-destructive"
                        onConfirm={() => deleteTask({ taskId: task._id, workspaceId })}
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
        </div>
      )}
    </div>
  );
}
