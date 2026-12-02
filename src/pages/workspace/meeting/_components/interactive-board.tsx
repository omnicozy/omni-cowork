import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useMutation } from "convex/react";
import {
  ArrowUp,
  ArrowUpLeft,
  Ban,
  ChevronDown,
  Circle,
  Eraser,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  Paperclip,
  Redo2,
  Smile,
  Square,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { splitByTopHeadings } from "@/lib/center-pane-insert.ts";
import { cn } from "@/lib/utils.ts";
import { useOptionalWorkspaceEditorBridge } from "@/pages/workspace/_lib/workspace-editor-bridge.tsx";
import BoardBlock, { type BoardAnnotation, type BoardTool, type GenericBoardBlock } from "./board-block.tsx";

const PALETTE_COLORS = [
  "#000000", "#ffffff", "#d4d4d4", "#a3a3a3", "#737373", "#525252",
  "#be185d", "#ef4444", "#f97316", "#f59e0b", "#eab308", "#facc15",
  "#84cc16", "#22c55e", "#10b981", "#06b6d4", "#3b82f6", "#4f46e5",
  "#7c3aed", "#6b21a8", "#fed7aa", "#c29b61", "#92400e", "#5c3a21",
  "#f472b6", "#fdba74", "#fef08a", "#86efac", "#7dd3fc", "#c4b5fd",
];

const STAMP_EMOJIS = ["👍", "❤️", "🔥", "⭐", "✅", "💡", "🚀", "👀"];

const ALLOWED_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "html", "htm", "md", "txt", "csv", "json", "pdf"]);

function extractGoogleSlidesEmbedUrl(text: string): string | null {
  const match = text.trim().match(/^https?:\/\/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) return null;
  return `https://docs.google.com/presentation/d/${match[1]}/embed?start=false&loop=false&delayms=3000`;
}

function detectPastedKind(text: string, hasAttachment: boolean): "markdown" | "html" | "image" {
  if (hasAttachment) return "image";
  const trimmed = text.trim();
  if (extractGoogleSlidesEmbedUrl(trimmed)) return "html";
  if (/^(<!doctype\s+html|<html[\s>]|<div[\s>]|<section[\s>]|<style[\s>]|<svg[\s>]|<table[\s>])/i.test(trimmed)) {
    return "html";
  }
  return "markdown";
}

type AnnotationHistoryItem = {
  blockId: string;
  item: BoardAnnotation;
};

export default function InteractiveBoard({
  meeting,
  projectBoardCanvasId,
  workspaceId,
  blocks,
  stageId = "meeting-board-stage",
  disabled = false,
}: {
  meeting?: Doc<"meetings">;
  projectBoardCanvasId?: Id<"projectCanvasItems">;
  workspaceId?: Id<"workspaces">;
  blocks: GenericBoardBlock[];
  stageId?: string;
  disabled?: boolean;
  currentUserName?: string;
}) {
  const meetingAddBlock = useMutation(api.meeting.addBlock);
  const meetingUploadUrl = useMutation(api.meeting.generateUploadUrl);
  const meetingUpdateMarkings = useMutation(api.meeting.updateBlockMarkings);
  const meetingDeleteBlock = useMutation(api.meeting.deleteBlock);

  const projectAddBlock = useMutation(api.project_board.addBlock);
  const projectUploadUrl = useMutation(api.project_board.generateUploadUrl);
  const projectUpdateMarkings = useMutation(api.project_board.updateBlockMarkings);
  const projectUpdateContent = useMutation(api.project_board.updateBlockContent);
  const projectDeleteBlock = useMutation(api.project_board.deleteBlock);

  const boardId = useId();
  const bridge = useOptionalWorkspaceEditorBridge();
  const activeBlockIdRef = useRef<string | null>(null);
  const blockApplyMapRef = useRef<Map<string, (markdown: string) => () => void>>(new Map());

  const handleActiveBlock = useCallback((blockId: string) => {
    activeBlockIdRef.current = blockId;
  }, []);

  const handleRegisterBlockApply = useCallback(
    (blockId: string, fn: ((markdown: string) => () => void) | null) => {
      if (fn) blockApplyMapRef.current.set(blockId, fn);
      else blockApplyMapRef.current.delete(blockId);
    },
    [],
  );

  const isProjectMode = Boolean(projectBoardCanvasId);
  const activeWorkspaceId = workspaceId ?? meeting?.workspaceId;

  const saveMarkings = (blockId: string, annotationsJson: string) =>
    isProjectMode
      ? projectUpdateMarkings({ blockId: blockId as Id<"projectBoardBlocks">, annotationsJson })
      : meetingUpdateMarkings({ blockId: blockId as Id<"meetingBlocks">, annotationsJson });

  const [activeTool, setActiveTool] = useState<BoardTool>("select");
  const [outlineColor, setOutlineColor] = useState("#ef4444");
  const [fillColor, setFillColor] = useState<string | null>(null);
  const [strokeWidth, setStrokeWidth] = useState(6);
  const [activeEmoji, setActiveEmoji] = useState("👍");

  const [stampPopoverOpen, setStampPopoverOpen] = useState(false);
  const [fillPopoverOpen, setFillPopoverOpen] = useState(false);
  const [outlinePopoverOpen, setOutlinePopoverOpen] = useState(false);

  const [undoStack, setUndoStack] = useState<AnnotationHistoryItem[]>([]);
  const [redoStack, setRedoStack] = useState<AnnotationHistoryItem[]>([]);

  const [content, setContent] = useState("");
  const [attachedFile, setAttachedFile] = useState<{ name: string; file: File } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [fullWidth, setFullWidth] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prevBlockCountRef = useRef(blocks.length);

  useEffect(() => {
    if (blocks.length > prevBlockCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
    prevBlockCountRef.current = blocks.length;
  }, [blocks.length]);

  // Clear active board block when clicking empty space outside any board block,
  // while preserving it when clicking into the right-pane chat or quote overlay.
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest("[data-board-block]") ||
        target.closest("[data-right-pane]") ||
        target.closest("[data-chat-composer]") ||
        target.closest("[data-quote-overlay]") ||
        target.closest("[role='dialog']") ||
        target.closest("[role='alertdialog']")
      ) {
        return;
      }
      activeBlockIdRef.current = null;
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  // Register InteractiveBoard as the active center-pane target for direct AI pushes.
  useEffect(() => {
    if (!bridge || disabled) return;
    return bridge.registerCenterPane({
      id: `interactive-board-${projectBoardCanvasId ?? meeting?._id ?? boardId}`,
      label: "Board",
      applyPush: async (payload) => {
        const activeId = activeBlockIdRef.current;
        if (activeId) {
          const applyFn = blockApplyMapRef.current.get(activeId);
          if (applyFn) {
            return applyFn(payload.markdown);
          }
        }

        const chunks = splitByTopHeadings(payload.markdown);
        if (chunks.length === 0) return;

        const createdIds: string[] = [];
        for (const chunk of chunks) {
          const firstLine = chunk.split("\n").find((l) => l.trim()) ?? "";
          const headingTitle = firstLine.replace(/^#{1,6}\s+/, "").trim().slice(0, 80);
          const blockTitle = headingTitle || payload.title || "AI Section";
          if (isProjectMode && projectBoardCanvasId) {
            const newId = await projectAddBlock({
              canvasItemId: projectBoardCanvasId,
              title: blockTitle,
              kind: "markdown",
              content: chunk,
            });
            if (typeof newId === "string") createdIds.push(newId);
          } else if (meeting) {
            const newId = await meetingAddBlock({
              meetingId: meeting._id,
              title: blockTitle,
              kind: "markdown",
              content: chunk,
            });
            if (typeof newId === "string") createdIds.push(newId);
          }
        }

        if (createdIds.length > 0) {
          return () => {
            for (const id of createdIds) {
              if (isProjectMode) {
                void projectDeleteBlock({ blockId: id as Id<"projectBoardBlocks"> }).catch(() => {});
              } else {
                void meetingDeleteBlock({ blockId: id as Id<"meetingBlocks"> }).catch(() => {});
              }
            }
          };
        }
      },
    });
  }, [
    bridge,
    disabled,
    boardId,
    isProjectMode,
    projectBoardCanvasId,
    meeting,
    projectAddBlock,
    meetingAddBlock,
    projectDeleteBlock,
    meetingDeleteBlock,
  ]);

  const handleAnnotationAdded = (blockId: string, item: BoardAnnotation) => {
    setUndoStack((prev) => [...prev, { blockId, item }]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    const block = blocks.find((b) => b._id === last.blockId);
    if (!block) return;
    let items: BoardAnnotation[] = [];
    try {
      items = JSON.parse(block.annotationsJson || "[]");
    } catch {
      items = [];
    }
    const next = items.filter((a) => a.id !== last.item.id);
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, last]);
    void saveMarkings(block._id, JSON.stringify(next));
  };

  const handleRedo = () => {
    const entry = redoStack[redoStack.length - 1];
    if (!entry) return;
    const block = blocks.find((b) => b._id === entry.blockId);
    if (!block) return;
    let items: BoardAnnotation[] = [];
    try {
      items = JSON.parse(block.annotationsJson || "[]");
    } catch {
      items = [];
    }
    const next = [...items, entry.item];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, entry]);
    void saveMarkings(block._id, JSON.stringify(next));
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!file.type.startsWith("image/") && file.type !== "application/pdf" && !ALLOWED_EXTENSIONS.has(ext)) {
      toast.error("Unsupported file. Allowed: Images, PDF, HTML, Markdown, TXT, CSV, JSON.");
      return;
    }

    if (file.type.startsWith("image/") || file.type === "application/pdf" || ext === "pdf") {
      setAttachedFile({ name: file.name, file });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setContent((prev) => (prev ? `${prev}\n\n${reader.result}` : (reader.result as string)));
        toast.success(`Loaded ${file.name}`);
      }
    };
    reader.readAsText(file);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) handleFileUpload(file);
        return;
      }
    }
  };

  const handlePresentSubmit = async () => {
    if (submitting) return;
    if (!content.trim() && !attachedFile) return;

    const detectedKind = detectPastedKind(content, Boolean(attachedFile));
    const slidesEmbed = !attachedFile ? extractGoogleSlidesEmbedUrl(content) : null;
    setSubmitting(true);
    try {
      let fileStorageId: Id<"_storage"> | undefined;
      let fileMimeType: string | undefined;

      if (attachedFile && activeWorkspaceId) {
        const uploadUrl = isProjectMode
          ? await projectUploadUrl({ workspaceId: activeWorkspaceId })
          : await meetingUploadUrl({ workspaceId: activeWorkspaceId });
        const mime =
          attachedFile.file.type ||
          (attachedFile.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream");
        const uploadRes = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": mime },
          body: attachedFile.file,
        });
        if (!uploadRes.ok) {
          throw new Error("Failed to upload file");
        }
        const json = (await uploadRes.json()) as { storageId: Id<"_storage"> };
        fileStorageId = json.storageId;
        fileMimeType = mime;
      }

      if (isProjectMode && projectBoardCanvasId) {
        await projectAddBlock({
          canvasItemId: projectBoardCanvasId,
          title: attachedFile?.name || (slidesEmbed ? "Google Slides" : "Presented Idea"),
          kind: detectedKind,
          content: slidesEmbed ?? content.trim(),
          fileStorageId,
          fileMimeType,
        });
      } else if (meeting) {
        await meetingAddBlock({
          meetingId: meeting._id,
          title: attachedFile?.name || (slidesEmbed ? "Google Slides" : "Presented Idea"),
          kind: detectedKind,
          content: slidesEmbed ?? content.trim(),
          fileStorageId,
          fileMimeType,
        });
      }
      setContent("");
      setAttachedFile(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to present");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Clean Annotation Bar (Select | Emoji Stamp | Rect Circle Line Arrow | Fill Outline | Eraser Undo Redo) */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto border-b border-border/70 bg-muted/20 px-3 py-1.5">
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            title="Select & Scroll"
            onClick={() => setActiveTool("select")}
            className={cn(
              "size-7 rounded-md",
              activeTool === "select" && "border border-sky-500/80 bg-muted text-foreground",
            )}
          >
            <MousePointer2 className="size-3.5" />
          </Button>

          <div className="mx-0.5 h-4 w-px bg-border" />

          {/* Emoji Stamp */}
          <Popover open={stampPopoverOpen} onOpenChange={setStampPopoverOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                title="Stamp Emoji"
                onClick={(e) => {
                  if (activeTool !== "stamp") {
                    e.preventDefault();
                    setActiveTool("stamp");
                  }
                }}
                className={cn(
                  "size-7 rounded-md",
                  activeTool === "stamp" && "border border-sky-500/80 bg-muted text-foreground",
                )}
              >
                {activeTool === "stamp" ? <span className="text-xs">{activeEmoji}</span> : <Smile className="size-3.5" />}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-48 border-border bg-white p-2 text-neutral-900 shadow-2xl dark:bg-neutral-900 dark:text-neutral-100">
              <div className="grid grid-cols-4 gap-1">
                {STAMP_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setActiveEmoji(emoji);
                      setActiveTool("stamp");
                      setStampPopoverOpen(false);
                    }}
                    className={cn(
                      "rounded-md py-1.5 text-lg hover:bg-muted",
                      activeEmoji === emoji && "bg-muted ring-1 ring-primary",
                    )}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>

          <div className="mx-0.5 h-4 w-px bg-border" />

          {/* Shape Tools: Rect, Circle, Line, Arrow */}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            title="Rectangle"
            onClick={() => setActiveTool("rect")}
            className={cn(
              "size-7 rounded-md",
              activeTool === "rect" && "border border-sky-500/80 bg-muted text-foreground",
            )}
          >
            <Square className="size-3.5" />
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            title="Circle / Oval"
            onClick={() => setActiveTool("circle")}
            className={cn(
              "size-7 rounded-md",
              activeTool === "circle" && "border border-sky-500/80 bg-muted text-foreground",
            )}
          >
            <Circle className="size-3.5" />
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            title="Line"
            onClick={() => setActiveTool("line")}
            className={cn(
              "size-7 rounded-md",
              activeTool === "line" && "border border-sky-500/80 bg-muted text-foreground",
            )}
          >
            <Minus className="size-3.5 rotate-45" />
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            title="Arrow"
            onClick={() => setActiveTool("arrow")}
            className={cn(
              "size-7 rounded-md",
              activeTool === "arrow" && "border border-sky-500/80 bg-muted text-foreground",
            )}
          >
            <ArrowUpLeft className="size-3.5" />
          </Button>

          <div className="mx-0.5 h-4 w-px bg-border" />

          {/* Fill Dropdown */}
          <Popover open={fillPopoverOpen} onOpenChange={setFillPopoverOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
              >
                {fillColor ? (
                  <span style={{ backgroundColor: fillColor }} className="size-3 rounded-full border border-border" />
                ) : (
                  <Ban className="size-3" />
                )}
                <span>Fill</span>
                <ChevronDown className="size-2.5 opacity-70" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 border-border bg-white p-3.5 text-neutral-900 shadow-2xl dark:bg-neutral-900 dark:text-neutral-100">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold">Fill Colour</p>
                  <button
                    type="button"
                    onClick={() => {
                      setFillColor(null);
                      setFillPopoverOpen(false);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] hover:bg-muted",
                      fillColor === null && "bg-muted font-semibold",
                    )}
                  >
                    <Ban className="size-3" />
                    No Fill
                  </button>
                </div>
                <div className="grid grid-cols-6 gap-2">
                  {PALETTE_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => {
                        setFillColor(color);
                        setFillPopoverOpen(false);
                      }}
                      style={{ backgroundColor: color }}
                      className={cn(
                        "size-7 rounded-full border border-border/60 transition",
                        fillColor === color ? "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background" : "hover:scale-105",
                      )}
                    />
                  ))}
                </div>
              </div>
            </PopoverContent>
          </Popover>

          {/* Outline Dropdown (Non-transparent ink + bolder line default) */}
          <Popover open={outlinePopoverOpen} onOpenChange={setOutlinePopoverOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1 rounded-md px-1.5 text-[11px] text-foreground"
              >
                <span
                  style={{ borderColor: outlineColor }}
                  className="size-3 rounded-full border-[2.5px]"
                />
                <span>Outline</span>
                <ChevronDown className="size-2.5 opacity-70" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 border-border bg-white p-3.5 text-neutral-900 shadow-2xl dark:bg-neutral-900 dark:text-neutral-100">
              <div className="space-y-3">
                <div>
                  <p className="mb-2 text-xs font-semibold">Outline Colours</p>
                  <div className="grid grid-cols-6 gap-2">
                    {PALETTE_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setOutlineColor(color)}
                        style={{ backgroundColor: color }}
                        className={cn(
                          "size-7 rounded-full border border-border/60 transition",
                          outlineColor === color ? "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background" : "hover:scale-105",
                        )}
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t border-border pt-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold">Line Weight</p>
                    <span className="text-[11px] text-muted-foreground">{strokeWidth}px</span>
                  </div>
                  <svg viewBox="0 0 200 32" className="h-8 w-full">
                    <line
                      x1="12"
                      y1="16"
                      x2="188"
                      y2="16"
                      stroke={outlineColor}
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                    />
                  </svg>
                  <input
                    type="range"
                    min={2}
                    max={14}
                    value={strokeWidth}
                    onChange={(e) => setStrokeWidth(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
              </div>
            </PopoverContent>
          </Popover>

          <div className="mx-0.5 h-4 w-px bg-border" />

          <Button
            type="button"
            size="icon"
            variant="ghost"
            title="Erase Annotation"
            onClick={() => setActiveTool("eraser")}
            className={cn(
              "size-7 rounded-md",
              activeTool === "eraser" && "border border-sky-500/80 bg-muted text-foreground",
            )}
          >
            <Eraser className="size-3.5" />
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            title="Undo"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            className="size-7 rounded-md"
          >
            <Undo2 className="size-3.5" />
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            title="Redo"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            className="size-7 rounded-md"
          >
            <Redo2 className="size-3.5" />
          </Button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="whitespace-nowrap text-[11px] text-muted-foreground">
            {blocks.length} {blocks.length === 1 ? "block" : "blocks"}
          </span>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            title={fullWidth ? "Standard width" : "Maximize board width"}
            onClick={() => setFullWidth((v) => !v)}
            className={cn(
              "size-7 rounded-md",
              fullWidth && "border border-sky-500/80 bg-muted text-foreground",
            )}
          >
            {fullWidth ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </Button>
        </div>
      </div>

      {/* Continuously Scrolling Board */}
      <div id={stageId} className="flex-1 overflow-y-auto p-4 sm:p-6">
        {blocks.length === 0 ? (
          <div className="mx-auto flex max-w-lg flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/15 px-6 py-16 text-center">
            <Layers className="mb-3 size-8 text-muted-foreground/60" />
            <h3 className="text-sm font-semibold text-foreground">Interactive Screen is Ready</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Presenters take turns adding blocks underneath. Type an idea below or ask an AI agent in chat to present.
            </p>
          </div>
        ) : (
          <div className={cn("mx-auto space-y-5", fullWidth ? "max-w-none" : "max-w-4xl")}>
            {blocks.map((block, idx) => (
              <BoardBlock
                key={block._id}
                block={block}
                index={idx}
                activeTool={activeTool}
                outlineColor={outlineColor}
                fillColor={fillColor}
                strokeWidth={strokeWidth}
                activeEmoji={activeEmoji}
                boardFullWidth={fullWidth}
                onAnnotationAdded={handleAnnotationAdded}
                onUpdateMarkings={saveMarkings}
                onActiveBlock={handleActiveBlock}
                onRegisterApplyPush={handleRegisterBlockApply}
                onUpdateContent={
                  isProjectMode
                    ? (id, patch) => projectUpdateContent({ blockId: id as Id<"projectBoardBlocks">, ...patch })
                    : undefined
                }
                onDelete={
                  isProjectMode
                    ? (id) => projectDeleteBlock({ blockId: id as Id<"projectBoardBlocks"> })
                    : undefined
                }
              />
            ))}
            <div ref={bottomRef} className="h-2" />
          </div>
        )}
      </div>

      {/* Slim Auto-Detecting Bottom Composer */}
      {!disabled && (
      <div className="border-t border-border bg-background/95 p-3">
        <div className="mx-auto max-w-4xl space-y-2">
          {attachedFile && (
            <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs">
              <span className="max-w-[240px] truncate font-medium text-foreground">{attachedFile.name}</span>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                title="Remove file"
              >
                <X className="size-3" />
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.pdf,.html,.htm,.md,.txt,.csv,.json"
            className="hidden"
            onChange={(e) => {
              handleFileUpload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          <div className="flex items-end gap-2 rounded-xl border border-border bg-muted/20 p-2 focus-within:ring-1 focus-within:ring-primary/50">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => fileInputRef.current?.click()}
              title="Upload file (Images, PDF, HTML, Markdown, TXT, CSV, JSON)"
              className="size-8 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
            >
              <Paperclip className="size-4" />
            </Button>

            <Textarea
              rows={2}
              value={content}
              onPaste={handlePaste}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handlePresentSubmit();
                }
              }}
              placeholder="Paste text, HTML, an image, or a Google Slides link — or upload a PDF/file..."
              className="min-h-[36px] resize-none border-0 bg-transparent px-0 py-1.5 text-xs leading-relaxed shadow-none focus-visible:ring-0"
            />

            <Button
              type="button"
              size="icon"
              disabled={submitting || (!content.trim() && !attachedFile)}
              onClick={() => void handlePresentSubmit()}
              title="Present on Board"
              className="size-8 shrink-0 rounded-lg"
            >
              <ArrowUp className="size-4" />
            </Button>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
