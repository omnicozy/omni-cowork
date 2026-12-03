import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  List,
  ListOrdered,
  Plus,
  Quote,
  Table as TableIcon,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDeleteDialog } from "@/components/confirm-delete.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { compressImageFileToDataUrl } from "@/lib/chat-attachments.ts";
import {
  insertIntoDocBlocks,
  type DocBlockSelection,
} from "@/lib/center-pane-insert.ts";
import {
  docBlocksToMarkdown,
  markdownToDocBlocks,
  newDocBlockId,
  type DocBlock,
} from "@/lib/doc-blocks.ts";
import { cn } from "@/lib/utils.ts";
import { useOptionalWorkspaceEditorBridge } from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";

type SlashCommandDef = {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  create: () => DocBlock;
};

type TurnIntoType =
  | "paragraph"
  | "h1"
  | "h2"
  | "h3"
  | "bullet_list"
  | "numbered_list"
  | "quote"
  | "callout";

const TURN_INTO_OPTIONS: {
  type: TurnIntoType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { type: "paragraph", label: "Text", icon: Type },
  { type: "h1", label: "Heading 1", icon: Heading1 },
  { type: "h2", label: "Heading 2", icon: Heading2 },
  { type: "h3", label: "Heading 3", icon: Heading3 },
  { type: "bullet_list", label: "Bulleted list", icon: List },
  { type: "numbered_list", label: "Numbered list", icon: ListOrdered },
  { type: "quote", label: "Quote", icon: Quote },
  { type: "callout", label: "Callout", icon: AlertCircle },
];

const SLASH_COMMANDS: SlashCommandDef[] = [
  {
    id: "h1",
    label: "Heading 1",
    hint: "Section title",
    keywords: "h1 heading title",
    icon: Heading1,
    create: () => ({ id: newDocBlockId(), type: "h1", text: "" }),
  },
  {
    id: "h2",
    label: "Heading 2",
    hint: "Subsection",
    keywords: "h2 heading subtitle",
    icon: Heading2,
    create: () => ({ id: newDocBlockId(), type: "h2", text: "" }),
  },
  {
    id: "h3",
    label: "Heading 3",
    hint: "Small heading",
    keywords: "h3 heading small",
    icon: Heading3,
    create: () => ({ id: newDocBlockId(), type: "h3", text: "" }),
  },
  {
    id: "table",
    label: "Table",
    hint: "Editable rows & columns",
    keywords: "table grid spreadsheet",
    icon: TableIcon,
    create: () => ({
      id: newDocBlockId(),
      type: "table",
      rows: [
        ["Item", "Owner", "Status"],
        ["", "", ""],
      ],
    }),
  },
  {
    id: "bullet_list",
    label: "Bulleted list",
    hint: "Simple bullet points",
    keywords: "list bullet ul",
    icon: List,
    create: () => ({ id: newDocBlockId(), type: "bullet_list", items: [""] }),
  },
  {
    id: "numbered_list",
    label: "Numbered list",
    hint: "Ordered steps",
    keywords: "list numbered ol steps",
    icon: ListOrdered,
    create: () => ({ id: newDocBlockId(), type: "numbered_list", items: [""] }),
  },
  {
    id: "callout",
    label: "Callout",
    hint: "Highlighted note box",
    keywords: "callout note highlight",
    icon: AlertCircle,
    create: () => ({ id: newDocBlockId(), type: "callout", text: "" }),
  },
  {
    id: "quote",
    label: "Quote",
    hint: "Blockquote",
    keywords: "quote blockquote",
    icon: Quote,
    create: () => ({ id: newDocBlockId(), type: "quote", text: "" }),
  },
  {
    id: "image",
    label: "Image",
    hint: "Upload or paste image URL",
    keywords: "image photo picture graphic",
    icon: ImageIcon,
    create: () => ({ id: newDocBlockId(), type: "image", src: "", alt: "" }),
  },
  {
    id: "paragraph",
    label: "Text",
    hint: "Plain paragraph",
    keywords: "text paragraph",
    icon: Type,
    create: () => ({ id: newDocBlockId(), type: "paragraph", text: "" }),
  },
];

function renderInlineFormatted(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

type NotionBlockEditorProps = {
  value: string;
  disabled?: boolean;
  header?: React.ReactNode;
  quoteSourceLabel?: string;
  registerBridge?: boolean;
  onRegisterApplyPush?: (fn: ((markdown: string) => () => void) | null) => void;
  onSelectionActive?: () => void;
  onChange: (nextMarkdown: string) => void;
};

export default function NotionBlockEditor({
  value,
  disabled = false,
  header,
  quoteSourceLabel,
  registerBridge = false,
  onRegisterApplyPush,
  onSelectionActive,
  onChange,
}: NotionBlockEditorProps) {
  const editorId = useId();
  const bridge = useOptionalWorkspaceEditorBridge();
  const [blocks, setBlocks] = useState<DocBlock[]>(() => markdownToDocBlocks(value));
  const [lastSyncedValue, setLastSyncedValue] = useState(value);
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [slashTarget, setSlashTarget] = useState<{ blockId: string; query: string } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [gutterMenu, setGutterMenu] = useState<{ blockId: string; mode: "add" | "actions" } | null>(null);
  const [draggedBlockId, setDraggedBlockId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ blockId: string; position: "before" | "after" } | null>(null);
  const [editingListItem, setEditingListItem] = useState<{ blockId: string; idx: number } | null>(null);
  const [pendingDeleteBlockId, setPendingDeleteBlockId] = useState<string | null>(null);
  const activeSelRef = useRef<DocBlockSelection | null>(null);
  const imgUploadTargetRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const recordSelection = (
    blockId: string,
    el: HTMLInputElement | HTMLTextAreaElement,
    listItemIndex?: number,
  ) => {
    activeSelRef.current = {
      blockId,
      start: el.selectionStart ?? el.value.length,
      end: el.selectionEnd ?? el.value.length,
      ...(listItemIndex !== undefined ? { listItemIndex } : {}),
    };
    onSelectionActive?.();
  };

  // Clear silent selection when clicking empty space outside any doc block,
  // while preserving selection when clicking into the right-pane chat or quote overlay.
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest("[data-doc-block]") ||
        target.closest("[data-right-pane]") ||
        target.closest("[data-chat-composer]") ||
        target.closest("[data-quote-overlay]") ||
        target.closest("[data-block-menu]") ||
        target.closest("[role='dialog']") ||
        target.closest("[role='alertdialog']")
      ) {
        return;
      }
      activeSelRef.current = null;
      setFocusedBlockId(null);
      setEditingListItem(null);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  // Close floating menus (gutter add/actions, slash commands) when clicking anywhere else.
  const menuOpen = gutterMenu !== null || slashTarget !== null;
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-block-menu]")) return;
      setGutterMenu(null);
      setSlashTarget(null);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setGutterMenu(null);
        setSlashTarget(null);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  if (value !== lastSyncedValue) {
    setLastSyncedValue(value);
    setBlocks(markdownToDocBlocks(value));
  }

  const commit = (next: DocBlock[]) => {
    const safe = next.length > 0 ? next : [{ id: newDocBlockId(), type: "paragraph" as const, text: "" }];
    setBlocks(safe);
    const md = docBlocksToMarkdown(safe);
    setLastSyncedValue(md);
    onChange(md);
  };

  const blocksRef = useRef(blocks);
  const commitRef = useRef(commit);

  const applyDirectPush = (incomingMarkdown: string): (() => void) => {
    const prevBlocks = blocksRef.current;
    const nextBlocks = insertIntoDocBlocks(
      prevBlocks,
      activeSelRef.current,
      incomingMarkdown,
    );
    commitRef.current(nextBlocks);
    return () => {
      commitRef.current(prevBlocks);
    };
  };

  const applyDirectPushRef = useRef(applyDirectPush);

  useEffect(() => {
    blocksRef.current = blocks;
    commitRef.current = commit;
    applyDirectPushRef.current = applyDirectPush;
  });

  useEffect(() => {
    if (!onRegisterApplyPush) return;
    if (disabled) {
      onRegisterApplyPush(null);
      return;
    }
    onRegisterApplyPush((md) => applyDirectPushRef.current(md));
    return () => onRegisterApplyPush(null);
  }, [onRegisterApplyPush, disabled]);

  useEffect(() => {
    if (!registerBridge || disabled || !bridge) return;
    return bridge.registerCenterPane({
      id: `doc-editor-${editorId}`,
      label: quoteSourceLabel || "Document",
      applyPush: (payload) => applyDirectPushRef.current(payload.markdown),
    });
  }, [registerBridge, disabled, bridge, editorId, quoteSourceLabel]);

  const updateBlock = (id: string, updater: (b: DocBlock) => DocBlock) => {
    commit(blocks.map((b) => (b.id === id ? updater(b) : b)));
  };

  const removeBlock = (id: string) => {
    commit(blocks.filter((b) => b.id !== id));
    if (slashTarget?.blockId === id) setSlashTarget(null);
  };

  const moveBlock = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    commit(next);
  };

  const reorderBlock = (sourceId: string, targetId: string, position: "before" | "after") => {
    if (sourceId === targetId) return;
    const fromIdx = blocks.findIndex((b) => b.id === sourceId);
    const toIdx = blocks.findIndex((b) => b.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...blocks];
    const [moved] = next.splice(fromIdx, 1);
    const adjustedToIdx = fromIdx < toIdx ? toIdx - 1 : toIdx;
    const insertIdx = position === "after" ? adjustedToIdx + 1 : adjustedToIdx;
    next.splice(insertIdx, 0, moved);
    commit(next);
  };

  const insertBlockAfter = (afterId: string | null, newBlock: DocBlock) => {
    if (!afterId) {
      commit([...blocks, newBlock]);
    } else {
      const idx = blocks.findIndex((b) => b.id === afterId);
      if (idx === -1) {
        commit([...blocks, newBlock]);
      } else {
        const next = [...blocks];
        next.splice(idx + 1, 0, newBlock);
        commit(next);
      }
    }
    setFocusedBlockId(newBlock.id);
  };

  const replaceBlockWithCommand = (blockId: string, cmd: SlashCommandDef) => {
    const created = cmd.create();
    commit(blocks.map((b) => (b.id === blockId ? created : b)));
    setSlashTarget(null);
    setSlashIndex(0);
    setFocusedBlockId(created.id);
  };

  /** Converts a text/list block into another text-based block type, preserving its content. */
  const convertBlock = (blockId: string, nextType: TurnIntoType) => {
    commit(
      blocks.map((b) => {
        if (b.id !== blockId) return b;
        const sourceText =
          "text" in b ? b.text : "items" in b ? b.items.join("\n") : "";
        if (nextType === "bullet_list" || nextType === "numbered_list") {
          const items = "items" in b
            ? b.items
            : sourceText.split("\n").map((l) => l.trim()).filter(Boolean);
          return { id: b.id, type: nextType, items: items.length > 0 ? items : [""] };
        }
        const text = nextType.startsWith("h") ? sourceText.replace(/\n+/g, " ").trim() : sourceText;
        return { id: b.id, type: nextType, text };
      }),
    );
  };

  const filteredCommands = slashTarget
    ? SLASH_COMMANDS.filter((c) => {
        const q = slashTarget.query.toLowerCase();
        return !q || c.label.toLowerCase().includes(q) || c.keywords.includes(q);
      })
    : [];

  const handleTextChange = (blockId: string, raw: string) => {
    if (raw.startsWith("/")) {
      setSlashTarget({ blockId, query: raw.slice(1).trim() });
      setSlashIndex(0);
    } else if (slashTarget?.blockId === blockId) {
      setSlashTarget(null);
    }
    updateBlock(blockId, (b) => ("text" in b ? { ...b, text: raw } : b));
  };

  const handleKeyDown = (e: React.KeyboardEvent, block: DocBlock) => {
    if (slashTarget?.blockId === block.id && filteredCommands.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % filteredCommands.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + filteredCommands.length) % filteredCommands.length);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const chosen = filteredCommands[slashIndex] ?? filteredCommands[0];
        if (chosen) replaceBlockWithCommand(block.id, chosen);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlashTarget(null);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey && block.type !== "quote" && block.type !== "callout") {
      e.preventDefault();
      insertBlockAfter(block.id, { id: newDocBlockId(), type: "paragraph", text: "" });
    }
  };

  const handleImageFile = async (file: File) => {
    const targetId = imgUploadTargetRef.current;
    if (!targetId) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      updateBlock(targetId, (b) =>
        b.type === "image" ? { ...b, src: dataUrl, alt: b.alt || file.name } : b,
      );
      toast.success("Image added to document");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load image");
    }
  };

  return (
    <div
      data-quote-source={quoteSourceLabel ?? "Document"}
      className="relative mx-auto flex h-full max-w-3xl flex-col overflow-hidden rounded-xl border bg-card"
    >
      {header}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleImageFile(file);
        }}
      />

      <div className="flex-1 space-y-1.5 overflow-y-auto px-4 py-4">
        {blocks.map((block, index) => {
          const isEditing = !disabled && focusedBlockId === block.id;
          const activeGutter = gutterMenu?.blockId === block.id ? gutterMenu.mode : null;
          const isDragging = draggedBlockId === block.id;
          const showDropBefore =
            dropTarget?.blockId === block.id && dropTarget.position === "before" && !isDragging;
          const showDropAfter =
            dropTarget?.blockId === block.id && dropTarget.position === "after" && !isDragging;
          return (
            <div
              key={block.id}
              data-doc-block
              onDragOver={(e) => {
                if (disabled || !draggedBlockId || draggedBlockId === block.id) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                const rect = e.currentTarget.getBoundingClientRect();
                const position = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
                setDropTarget((cur) =>
                  cur?.blockId === block.id && cur.position === position
                    ? cur
                    : { blockId: block.id, position },
                );
              }}
              onDrop={(e) => {
                if (disabled || !draggedBlockId) return;
                e.preventDefault();
                const pos = dropTarget?.blockId === block.id ? dropTarget.position : "after";
                reorderBlock(draggedBlockId, block.id, pos);
                setDraggedBlockId(null);
                setDropTarget(null);
              }}
              className={cn(
                "group relative min-w-0 rounded-md py-1 pr-2 pl-12 break-words transition-colors [overflow-wrap:anywhere] hover:bg-muted/25",
                isDragging && "opacity-40",
                showDropBefore && "border-t-2 border-primary",
                showDropAfter && "border-b-2 border-primary",
              )}
            >
              {!disabled && (
                <div
                  data-block-menu
                  className={cn(
                    "absolute top-1 left-1 z-10 flex items-center gap-0.5 transition-opacity",
                    activeGutter ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
                  )}
                >
                  <button
                    type="button"
                    aria-label="Add block below"
                    title="Add block below"
                    onClick={() =>
                      setGutterMenu((cur) =>
                        cur?.blockId === block.id && cur.mode === "add"
                          ? null
                          : { blockId: block.id, mode: "add" },
                      )
                    }
                    className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <Plus className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    draggable={!disabled}
                    aria-label="Drag to move or click for block options"
                    title="Drag to move · Click to open menu"
                    onDragStart={(e) => {
                      if (disabled) return;
                      setGutterMenu(null);
                      setDraggedBlockId(block.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", block.id);
                    }}
                    onDragEnd={() => {
                      setDraggedBlockId(null);
                      setDropTarget(null);
                    }}
                    onClick={() =>
                      setGutterMenu((cur) =>
                        cur?.blockId === block.id && cur.mode === "actions"
                          ? null
                          : { blockId: block.id, mode: "actions" },
                      )
                    }
                    className="cursor-grab rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground active:cursor-grabbing"
                  >
                    <GripVertical className="size-3.5" />
                  </button>
                </div>
              )}

              {!disabled && activeGutter === "add" && (
                <div
                  data-block-menu
                  role="menu"
                  aria-label="Insert block"
                  className="absolute top-7 left-1 z-30 w-56 rounded-lg border bg-popover p-1 shadow-lg"
                >
                  <div className="px-2 py-1 text-[10px] font-medium text-muted-foreground">
                    Insert block below
                  </div>
                  {SLASH_COMMANDS.map((cmd) => (
                    <button
                      key={cmd.id}
                      type="button"
                      onClick={() => {
                        insertBlockAfter(block.id, cmd.create());
                        setGutterMenu(null);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
                    >
                      <cmd.icon className="size-3.5 shrink-0 text-primary" />
                      <span className="font-medium">{cmd.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {!disabled && activeGutter === "actions" && (
                <div
                  data-block-menu
                  role="menu"
                  aria-label="Block actions"
                  className="absolute top-7 left-6 z-30 w-48 rounded-lg border bg-popover p-1 shadow-lg"
                >
                  {TURN_INTO_OPTIONS.some((o) => o.type === block.type) && (
                    <>
                      <div className="px-2 pt-1 pb-0.5 text-[10px] font-medium text-muted-foreground">
                        Turn into
                      </div>
                      <div className="grid grid-cols-4 gap-0.5 px-1 pb-1">
                        {TURN_INTO_OPTIONS.map((opt) => (
                          <button
                            key={opt.type}
                            type="button"
                            title={opt.label}
                            aria-label={`Turn into ${opt.label}`}
                            onClick={() => {
                              convertBlock(block.id, opt.type);
                              setGutterMenu(null);
                            }}
                            className={cn(
                              "flex h-7 cursor-pointer items-center justify-center rounded-md hover:bg-accent",
                              block.type === opt.type && "bg-primary/15 text-primary",
                            )}
                          >
                            <opt.icon className="size-3.5" />
                          </button>
                        ))}
                      </div>
                      <div className="my-1 border-t" />
                    </>
                  )}
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => {
                      moveBlock(index, -1);
                      setGutterMenu(null);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent disabled:opacity-40"
                  >
                    <ArrowUp className="size-3.5" /> Move up
                  </button>
                  <button
                    type="button"
                    disabled={index === blocks.length - 1}
                    onClick={() => {
                      moveBlock(index, 1);
                      setGutterMenu(null);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent disabled:opacity-40"
                  >
                    <ArrowDown className="size-3.5" /> Move down
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDeleteBlockId(block.id);
                      setGutterMenu(null);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="size-3.5" /> Delete block
                  </button>
                </div>
              )}

              {/* Heading 1/2/3 — compact sizes */}
              {(block.type === "h1" || block.type === "h2" || block.type === "h3") && (
                isEditing ? (
                  <input
                    autoFocus
                    value={block.text}
                    onFocus={(e) => recordSelection(block.id, e.currentTarget)}
                    onSelect={(e) => recordSelection(block.id, e.currentTarget)}
                    onKeyUp={(e) => recordSelection(block.id, e.currentTarget)}
                    onClick={(e) => recordSelection(block.id, e.currentTarget)}
                    onBlur={() => setFocusedBlockId(null)}
                    onChange={(e) => {
                      handleTextChange(block.id, e.target.value);
                      recordSelection(block.id, e.currentTarget);
                    }}
                    onKeyDown={(e) => handleKeyDown(e, block)}
                    placeholder={`Heading ${block.type.slice(1)}`}
                    className={cn(
                      "w-full bg-transparent outline-none",
                      block.type === "h1" && "font-serif text-lg font-semibold tracking-tight",
                      block.type === "h2" && "font-serif text-base font-semibold",
                      block.type === "h3" && "text-sm font-semibold",
                    )}
                  />
                ) : (
                  <div
                    role="button"
                    tabIndex={disabled ? -1 : 0}
                    onClick={() => !disabled && setFocusedBlockId(block.id)}
                    onKeyDown={(e) => {
                      if (!disabled && e.key === "Enter") setFocusedBlockId(block.id);
                    }}
                    className={cn(
                      "cursor-text",
                      block.type === "h1" && "font-serif text-lg font-semibold tracking-tight",
                      block.type === "h2" && "pt-1 font-serif text-base font-semibold",
                      block.type === "h3" && "pt-0.5 text-sm font-semibold",
                      !block.text.trim() && "text-muted-foreground/50",
                    )}
                  >
                    {block.text.trim() ? renderInlineFormatted(block.text) : `Heading ${block.type.slice(1)}`}
                  </div>
                )
              )}

              {/* Paragraph */}
              {block.type === "paragraph" && (
                isEditing ? (
                  <textarea
                    autoFocus
                    rows={Math.max(1, block.text.split("\n").length)}
                    value={block.text}
                    onFocus={(e) => recordSelection(block.id, e.currentTarget)}
                    onSelect={(e) => recordSelection(block.id, e.currentTarget)}
                    onKeyUp={(e) => recordSelection(block.id, e.currentTarget)}
                    onClick={(e) => recordSelection(block.id, e.currentTarget)}
                    onBlur={() => {
                      setTimeout(() => setFocusedBlockId((cur) => (cur === block.id ? null : cur)), 150);
                    }}
                    onChange={(e) => {
                      handleTextChange(block.id, e.target.value);
                      recordSelection(block.id, e.currentTarget);
                    }}
                    onKeyDown={(e) => handleKeyDown(e, block)}
                    placeholder="Type '/' for commands (table, heading, callout, image)..."
                    className="field-sizing-content w-full resize-none bg-transparent text-sm leading-relaxed outline-none"
                  />
                ) : (
                  <div
                    role="button"
                    tabIndex={disabled ? -1 : 0}
                    onClick={() => !disabled && setFocusedBlockId(block.id)}
                    onKeyDown={(e) => {
                      if (!disabled && e.key === "Enter") setFocusedBlockId(block.id);
                    }}
                    className={cn(
                      "min-h-6 cursor-text text-sm leading-relaxed whitespace-pre-wrap",
                      !block.text.trim() && "text-muted-foreground/50",
                    )}
                  >
                    {block.text.trim()
                      ? renderInlineFormatted(block.text)
                      : "Type '/' for commands (table, heading, callout, image)..."}
                  </div>
                )
              )}

              {/* Quote & Callout */}
              {(block.type === "quote" || block.type === "callout") && (
                <div
                  className={cn(
                    "rounded-md px-3 py-2 text-sm",
                    block.type === "callout"
                      ? "flex items-start gap-2 border border-primary/25 bg-primary/5"
                      : "border-l-2 border-primary/50 pl-3 text-muted-foreground italic",
                  )}
                >
                  {block.type === "callout" && (
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-primary" />
                  )}
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <textarea
                        autoFocus
                        rows={Math.max(1, block.text.split("\n").length)}
                        value={block.text}
                        onFocus={(e) => recordSelection(block.id, e.currentTarget)}
                        onSelect={(e) => recordSelection(block.id, e.currentTarget)}
                        onKeyUp={(e) => recordSelection(block.id, e.currentTarget)}
                        onClick={(e) => recordSelection(block.id, e.currentTarget)}
                        onBlur={() => setFocusedBlockId(null)}
                        onChange={(e) => {
                          handleTextChange(block.id, e.target.value);
                          recordSelection(block.id, e.currentTarget);
                        }}
                        placeholder={block.type === "callout" ? "Callout note..." : "Quote..."}
                        className="field-sizing-content w-full resize-none bg-transparent text-sm leading-relaxed not-italic outline-none"
                      />
                    ) : (
                      <div
                        role="button"
                        tabIndex={disabled ? -1 : 0}
                        onClick={() => !disabled && setFocusedBlockId(block.id)}
                        className="cursor-text whitespace-pre-wrap"
                      >
                        {block.text.trim()
                          ? renderInlineFormatted(block.text)
                          : block.type === "callout"
                            ? "Callout note..."
                            : "Quote..."}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Bulleted & Numbered Lists */}
              {(block.type === "bullet_list" || block.type === "numbered_list") && (
                <div className="space-y-1 pl-1">
                  {block.items.map((itemText, itemIdx) => {
                    const editingThis =
                      !disabled &&
                      editingListItem?.blockId === block.id &&
                      editingListItem.idx === itemIdx;
                    const setItems = (nextItems: string[]) =>
                      updateBlock(block.id, (b) =>
                        b.type === "bullet_list" || b.type === "numbered_list"
                          ? { ...b, items: nextItems }
                          : b,
                      );
                    return (
                      <div key={itemIdx} className="flex min-w-0 items-start gap-2 text-sm">
                        <span className="mt-0.5 w-4 shrink-0 text-right text-xs leading-relaxed text-muted-foreground">
                          {block.type === "numbered_list" ? `${itemIdx + 1}.` : "•"}
                        </span>
                        {editingThis ? (
                          <textarea
                            autoFocus
                            rows={1}
                            value={itemText}
                            onFocus={(e) => {
                              setFocusedBlockId(block.id);
                              recordSelection(block.id, e.currentTarget, itemIdx);
                            }}
                            onSelect={(e) => recordSelection(block.id, e.currentTarget, itemIdx)}
                            onKeyUp={(e) => recordSelection(block.id, e.currentTarget, itemIdx)}
                            onClick={(e) => recordSelection(block.id, e.currentTarget, itemIdx)}
                            onBlur={() =>
                              setEditingListItem((cur) =>
                                cur?.blockId === block.id && cur.idx === itemIdx ? null : cur,
                              )
                            }
                            onChange={(e) => {
                              const nextItems = [...block.items];
                              nextItems[itemIdx] = e.target.value.replace(/\n/g, " ");
                              setItems(nextItems);
                              recordSelection(block.id, e.currentTarget, itemIdx);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.shiftKey) {
                                e.preventDefault();
                                const nextItems = [...block.items];
                                nextItems.splice(itemIdx + 1, 0, "");
                                setItems(nextItems);
                                setEditingListItem({ blockId: block.id, idx: itemIdx + 1 });
                              } else if (
                                e.key === "Backspace" &&
                                itemText === "" &&
                                block.items.length > 1
                              ) {
                                e.preventDefault();
                                setItems(block.items.filter((_, idx) => idx !== itemIdx));
                                setEditingListItem(
                                  itemIdx > 0 ? { blockId: block.id, idx: itemIdx - 1 } : null,
                                );
                              } else if (e.key === "Escape") {
                                e.currentTarget.blur();
                              }
                            }}
                            placeholder="List item..."
                            className="field-sizing-content min-w-0 flex-1 resize-none bg-transparent leading-relaxed outline-none"
                          />
                        ) : (
                          <div
                            role={disabled ? undefined : "button"}
                            tabIndex={disabled ? -1 : 0}
                            onClick={() =>
                              !disabled && setEditingListItem({ blockId: block.id, idx: itemIdx })
                            }
                            onKeyDown={(e) => {
                              if (!disabled && e.key === "Enter") {
                                setEditingListItem({ blockId: block.id, idx: itemIdx });
                              }
                            }}
                            className={cn(
                              "min-w-0 flex-1 leading-relaxed whitespace-pre-wrap",
                              !disabled && "cursor-text",
                              !itemText.trim() && "text-muted-foreground/50",
                            )}
                          >
                            {itemText.trim() ? renderInlineFormatted(itemText) : "List item..."}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Interactive Table Block */}
              {block.type === "table" && (
                <div className="space-y-1.5 overflow-x-auto py-1">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr>
                        {block.rows[0]?.map((cell, cIdx) => (
                          <th
                            key={cIdx}
                            className="border border-border bg-muted/50 px-2 py-1.5 text-left font-semibold"
                          >
                            {disabled ? (
                              cell
                            ) : (
                              <input
                                value={cell}
                                aria-label={`Header column ${cIdx + 1}`}
                                onChange={(e) => {
                                  const nextRows = block.rows.map((r, rI) =>
                                    rI === 0 ? r.map((c, cI) => (cI === cIdx ? e.target.value : c)) : r,
                                  );
                                  updateBlock(block.id, (b) =>
                                    b.type === "table" ? { ...b, rows: nextRows } : b,
                                  );
                                }}
                                placeholder={`Column ${cIdx + 1}`}
                                className="w-full bg-transparent font-semibold outline-none"
                              />
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.rows.slice(1).map((row, rOffset) => {
                        const rIdx = rOffset + 1;
                        return (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="border border-border px-2 py-1.5">
                                {disabled ? (
                                  cell
                                ) : (
                                  <input
                                    value={cell}
                                    aria-label={`Row ${rIdx} column ${cIdx + 1}`}
                                    onChange={(e) => {
                                      const nextRows = block.rows.map((r, rI) =>
                                        rI === rIdx
                                          ? r.map((c, cI) => (cI === cIdx ? e.target.value : c))
                                          : r,
                                      );
                                      updateBlock(block.id, (b) =>
                                        b.type === "table" ? { ...b, rows: nextRows } : b,
                                      );
                                    }}
                                    placeholder="..."
                                    className="w-full bg-transparent outline-none"
                                  />
                                )}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!disabled && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          const cols = block.rows[0]?.length ?? 2;
                          updateBlock(block.id, (b) =>
                            b.type === "table"
                              ? { ...b, rows: [...b.rows, Array.from({ length: cols }, () => "")] }
                              : b,
                          );
                        }}
                        className="cursor-pointer text-muted-foreground hover:text-foreground"
                      >
                        + Row
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          updateBlock(block.id, (b) =>
                            b.type === "table"
                              ? {
                                  ...b,
                                  rows: b.rows.map((r, i) => [
                                    ...r,
                                    i === 0 ? `Column ${r.length + 1}` : "",
                                  ]),
                                }
                              : b,
                          );
                        }}
                        className="cursor-pointer text-muted-foreground hover:text-foreground"
                      >
                        + Column
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Image Block */}
              {block.type === "image" && (
                block.src ? (
                  <img
                    src={block.src}
                    alt={block.alt || "Document image"}
                    className="max-h-96 max-w-full rounded-md object-contain"
                  />
                ) : (
                  <div className="space-y-2 rounded-lg border bg-background/50 p-3">
                    <p className="text-xs text-muted-foreground">
                      Add an image by uploading a screenshot/photo or pasting an image URL.
                    </p>
                    {!disabled && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 cursor-pointer gap-1 px-2 text-xs"
                          onClick={() => {
                            imgUploadTargetRef.current = block.id;
                            fileInputRef.current?.click();
                          }}
                        >
                          <Upload className="size-3" /> Upload image
                        </Button>
                        <Input
                          value=""
                          placeholder="Or paste https:// image URL..."
                          onChange={(e) =>
                            updateBlock(block.id, (b) =>
                              b.type === "image" ? { ...b, src: e.target.value } : b,
                            )
                          }
                          className="h-7 min-w-[180px] flex-1 text-xs"
                        />
                      </div>
                    )}
                  </div>
                )
              )}

              {/* Floating Slash Command Menu */}
              {slashTarget?.blockId === block.id && filteredCommands.length > 0 && (
                <div
                  data-block-menu
                  role="listbox"
                  aria-label="Slash commands"
                  className="absolute top-full left-2 z-30 mt-1 w-64 rounded-lg border bg-popover p-1 shadow-lg"
                >
                  {filteredCommands.map((cmd, idx) => (
                    <button
                      key={cmd.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        replaceBlockWithCommand(block.id, cmd);
                      }}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs",
                        idx === slashIndex ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                      )}
                    >
                      <cmd.icon className="size-3.5 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{cmd.label}</p>
                        <p className="text-[10px] text-muted-foreground">{cmd.hint}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <ConfirmDeleteDialog
        open={pendingDeleteBlockId !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteBlockId(null);
        }}
        title="Delete block?"
        description="Are you sure you want to remove this block from the document?"
        confirmLabel="Delete"
        onConfirm={() => {
          if (pendingDeleteBlockId) removeBlock(pendingDeleteBlockId);
          setPendingDeleteBlockId(null);
        }}
      />
    </div>
  );
}
